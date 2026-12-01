// Renders Tela's drawings of Office graphics to PNG so a person (or Claude) can look at them:
// a real EMF, a column chart, a pie chart, a SmartArt drawing.
// node node_modules/tsx/dist/cli.mjs scripts/tela/formats/renderGraphics.ts <emf> <outDir>
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { emfToSvg } from '../../../services/text/formats/metafile';
import { chartToSvg, smartArtToSvg } from '../../../services/text/formats/officeChart';
import { SAMPLE_COLUMN_CHART, SAMPLE_PIE_CHART, SAMPLE_SMARTART } from './graphicsSamples';

const [emfPath, outDir = 'D:/plajah-tmp/tela-graphics/render'] = process.argv.slice(2);
mkdirSync(outDir, { recursive: true });
const out: [string, string | null][] = [
  ['column-chart', chartToSvg(SAMPLE_COLUMN_CHART, 480, 288)],
  ['pie-chart', chartToSvg(SAMPLE_PIE_CHART, 400, 288)],
  ['smartart', smartArtToSvg(SAMPLE_SMARTART, 480, 200)],
];
if (emfPath) out.push(['emf', emfToSvg(new Uint8Array(readFileSync(emfPath)))?.svg ?? null]);
for (const [name, svg] of out) {
  if (!svg) { console.log(name, 'NULL'); continue; }
  writeFileSync(join(outDir, `${name}.svg`), svg);
  await sharp(Buffer.from(svg), { density: 144 }).flatten({ background: '#ffffff' }).png().toFile(join(outDir, `${name}.png`));
  console.log(name, svg.length, 'chars');
}
