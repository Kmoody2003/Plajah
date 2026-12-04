// Grounding eval gate: npx tsx scripts/grounding-eval.ts
// Runs the no-model, keyword-only lane (nothing is downloaded or run on a GPU). Exits 1 on a regression.
// Model lanes are not run here; call runEval() with a model from the app to measure them.
import fs from 'node:fs';
import { runEval, type EvalPack } from '../services/grounding/eval';

const { packs } = JSON.parse(fs.readFileSync(new URL('../tests/fixtures/grounding/packs.json', import.meta.url), 'utf8')) as { packs: EvalPack[] };

/** Floors set from the measured baseline. Raise them when retrieval improves; never lower quietly. */
const FLOOR = { citationPrecision: 0.7, recall: 0.9, notFoundCorrect: 0.85, conflictsCaught: 1 };
const CEILING = { brokenCites: 0, falseNotFound: 0.1 };

const report = await runEval(packs);
const { failures, ...numbers } = report;
console.log('Lane: no model, keyword search');
console.table(numbers);
if (failures.length) console.log(`Misses:\n  ${failures.join('\n  ')}`);

const broken = [
  ...Object.entries(FLOOR).filter(([k, v]) => report[k as keyof typeof FLOOR] < v).map(([k, v]) => `${k} below ${v}`),
  ...Object.entries(CEILING).filter(([k, v]) => report[k as keyof typeof CEILING] > v).map(([k, v]) => `${k} above ${v}`),
];
if (broken.length) { console.error(`REGRESSION: ${broken.join('; ')}`); process.exit(1); }
console.log('Eval gate passed.');
