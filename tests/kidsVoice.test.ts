import { test } from 'node:test';
import assert from 'node:assert/strict';
import { block } from '../services/kids/channel';
import { SEGMENTS } from '../services/kids/segments';
import type { Who } from '../services/kids/types';
import { DIALOGUE_SEED, recordedLine, voiceUrl } from '../services/kids/voice';
import { VOICE_LINES } from '../services/kids/voiceLines';

test('every line a channel can air has a recording', () => {
  for (const age of ['toddler', 'prek', 'k2'] as const) for (const number of [0, 5]) for (const p of block(age, number)) {
    if (p.kind !== 'segment') continue;
    assert.equal(p.seed, DIALOGUE_SEED);
    for (const b of SEGMENTS[p.id](p.seed).beats) {
      const said: [Who, string][] = b.k === 'say' ? [[b.who, b.text]] : b.k === 'ask' ? [b.text, b.praise, b.retry].map((t) => [b.who, t] as [Who, string]) : b.k === 'move' ? [['tutto', b.text]] : [];
      for (const [who, text] of said) assert.ok(recordedLine(who, text), `${p.id}: no recording for ${who} "${text}"`);
    }
  }
});

test('every recording has its own server address', () => {
  const ids = Object.values(VOICE_LINES).map(([id]) => id);
  assert.equal(new Set(ids).size, ids.length);
  assert.match(voiceUrl(ids[0]), /^https:\/\/firebasestorage\.googleapis\.com\/.*kids%2Fvoice%2Fv1%2F.*\.mp3\?alt=media&token=/);
});

test('an unrecorded line has no recording, so the device voice is used', () => {
  assert.equal(recordedLine('tutto', 'A line nobody recorded.'), null);
});
