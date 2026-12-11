/**
 * Era Clash 3D, Chapter I score: the Composer Council's review of each cue's brief.
 *
 *   node node_modules/tsx/dist/cli.mjs scripts/games/eraClash3dCouncil.ts [--json out.json]
 *
 * Deterministic (no AI key): the same briefs always get the same notes. The briefs mirror the cues in
 * services/melos/eraClash3dScore.ts; the notes shaped that writing and are recorded in docs/era-clash-3d-score.md.
 * Seat names only: `inspiredBy` is never printed.
 */
import fs from 'node:fs';
import { parseSongPrompt } from '../../services/melos/direct/songPrompt';
import { compileSongBrief } from '../../services/melos/direct/songBrief';
import { reviewWithCouncil, seatById } from '../../services/melos/council/signatureCouncils';

export const BRIEFS: Record<string, { style: string; form: string }> = {
  '3d-explore': {
    style: 'title: Otsu-no-ura Road\ncinematic game score, ambient travel, koto, shamisen, shakuhachi, soft taiko, harp, cello, D minor, 72 bpm',
    form: '[Intro | 2 bars | pp]\n[Theme | 8 bars | p]\n[Development | 8 bars | mp]\n[Interlude | 4 bars | pp]\n[Theme | 8 bars | mp]\n[Outro | 4 bars | p]',
  },
  '3d-combat': {
    style: 'title: Wako on the Road\ncinematic game score, epic battle, massive taiko ensemble, strings ostinato, shamisen, koto, D minor, 144 bpm',
    form: '[Intro | 4 bars | f]\n[Theme | 8 bars | f]\n[Development | 8 bars | ff]\n[Breakdown | 4 bars | mf]\n[Build | 4 bars | f]\n[Theme | 8 bars | ff]\n[Development | 8 bars | ff]\n[Outro | 4 bars | f]',
  },
  '3d-boss': {
    style: 'title: The Wako Captain\ncinematic game score, epic boss battle, massive taiko ensemble, low strings, contrabass, biwa, shamisen, D minor, 144 bpm',
    form: '[Intro | 4 bars | ff]\n[Theme | 8 bars | ff]\n[Development | 8 bars | ff]\n[Breakdown | 4 bars | mf]\n[Build | 4 bars | f]\n[Theme | 8 bars | ff]\n[Recap | 8 bars | ff]\n[Outro | 4 bars | ff]',
  },
  '3d-shrine': {
    style: 'title: Glade of the Archangel\ncinematic game score, sacred ambient, low choir, strings, harp, koto, D major, 60 bpm',
    form: '[Intro | 2 bars | pp]\n[Theme | 6 bars | p]\n[Interlude | 4 bars | pp]\n[Theme | 6 bars | p]',
  },
  '3d-narration': {
    style: 'title: The Falling Petal (narration bed)\ncinematic game score, quiet underscore, koto, low strings, D minor, 72 bpm',
    form: '[Intro | 2 bars | pp]\n[Theme | 6 bars | pp]\n[Interlude | 4 bars | pp]\n[Theme | 4 bars | pp]',
  },
};

export function councilFor(id: string) {
  const b = BRIEFS[id];
  const brief = compileSongBrief(parseSongPrompt({ style: b.style, lyrics: b.form }));
  return { brief, review: reviewWithCouncil('composer', brief) };
}

if (process.argv[1]?.split(/[\\/]/).pop() === 'eraClash3dCouncil.ts') {
  const out: Record<string, unknown> = {};
  for (const id of Object.keys(BRIEFS)) {
    const { brief, review } = councilFor(id);
    console.log(`\n== ${id}  (${brief.pack.label}, ${brief.bpm} bpm, ${brief.keyName}, lineup: ${brief.lineup.map((s) => s.as).join(', ')})`);
    for (const n of review.notes) console.log(`  [${n.level}] ${seatById(n.from)?.name}: ${n.message}`);
    for (const t of review.tensions) console.log(`  <tension> ${t.text}`);
    out[id] = { bpm: brief.bpm, key: brief.keyName, pack: brief.pack.label, notes: review.notes.map((n) => ({ seat: seatById(n.from)?.name, level: n.level, message: n.message })), tensions: review.tensions.map((t) => t.text) };
  }
  const j = process.argv.indexOf('--json');
  if (j > 0) fs.writeFileSync(process.argv[j + 1], JSON.stringify(out, null, 1));
}
