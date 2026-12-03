/**
 * lidWeights.ts — DEVELOPMENT: how far each vertex of the head (at the landmark-binding level) travels in a blink.
 *
 *     npx tsx scripts/avatar/lidWeights.ts
 *
 * Writes heads/lid-travel.L<k>.f32 (metres, one float per vertex; the same for every look — the looks share the
 * head's topology). scripts/avatar/lidSkin.py uses it to find the lid skin in a look's skin picture.
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { cageDeltas, upsample } from '../../playkit/head/headMesh';
import { HEADS, loadKit } from './exprBasis';

const kit = loadKit(), n = kit.level.position.length / 3, out = new Float32Array(n);
for (const name of ['eyeBlinkLeft', 'eyeBlinkRight']) {
  const d = upsample(kit.level, cageDeltas(kit.cage, kit.shape(name)));
  for (let i = 0; i < n; i++) out[i] = Math.max(out[i], Math.hypot(d[i * 3], d[i * 3 + 1], d[i * 3 + 2]));
}
const file = join(HEADS, `lid-travel.L${kit.level.level}.f32`);
writeFileSync(file, Buffer.from(out.buffer));
console.log(`${file}: ${n} vertices, ${out.filter((v) => v > 0.002).length} travel more than 2 mm, most ${(Math.max(...out) * 1000).toFixed(1)} mm`);
